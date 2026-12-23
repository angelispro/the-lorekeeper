# Lorekeeper

A Foundry VTT module for D&D 5e that turns knowledge rolls into campaign lore and keeps track of every NPC your party meets.

A player rolls Arcana, History, Nature or Religion about a creature, person, place or thing. You get a card with the right lore for that roll, taken from your own journals, and one click whispers it to the player. Everything the party learns goes into **The Lore**, a players' journal that writes itself.

- **Foundry** 13 and 14
- **System** dnd5e 5 and 6
- **Works with, not required:** midi-qol and Angel's Emporium

## What it looks like

These are from a test world, using the example NPC the module can add for you (Maren Holloway, the ferrywoman).

| | |
| --- | --- |
| ![A player's dossier for Maren Holloway: her portrait, Wary toward the party with the GM's reason "You took her ferry across by force", her quote, and a row of pips for each band: Folk and Hunters all known, two Few still to learn](docs/screenshots/player-dossier.jpg) | ![Maren's page in The Lore, the players' journal: her quote, where they met her, her ties, what the folk say and what hunters know](docs/screenshots/the-lore-page.jpg) |
| **A player's dossier.** Only what the party earned, a pip a clue, how much is still hidden, and how the face feels about the party, and why. | **The Lore.** The players' journal writes itself. |
| ![The GM's dossier with Show how it reads: each paragraph of Maren's lore page marked Folk DC 10, Hunters DC 15 or Few DC 20](docs/screenshots/gm-dossier-reads.jpg) | ![The players' Factions board: the Grey Water Smugglers, with one hooded member and the clue the party found](docs/screenshots/player-factions.jpg) |
| **The GM's dossier.** Show how it reads marks the DC of every paragraph. | **Factions.** Members stay hooded until the party learns who they are. |
| ![A player's Web opened on Maren Holloway: Pip on her ring, the words Aunt and nephew in a pill on their tie, and the trail Pip, Maren Holloway in the bar](docs/screenshots/web-ring.jpg) | ![The GM's Settings: During play open, with What players learn first and How the party learns at the top; At setup and Tools below](docs/screenshots/gm-settings.jpg) |
| **The Web, for a player.** It opens on one face with its ties around it, and a trail back. | **Settings.** During play, At setup, and every tool in Tools. |
| ![The GM's card: the tabs and the windows of play in one row, and Learned lately as a feed, each face's picture or initials beside who learned it and its band](docs/screenshots/gm-card.jpg) | ![Try Size Up on Maren: the steps ticked, Roll for Erling and Show all three, and three results side by side: a 6 that learns nothing, an 11 that learns what the folk say, a 21 that reaches what few know](docs/screenshots/try-size-up.jpg) |
| **The GM's card.** Pending rolls, then what the party learned lately. | **Try Size Up.** Maren on your scene, a real roll, or three results side by side; Tidy up puts it all back. |
| ![What each band reveals: a table of facts (how it moves, how protected it looks, its armour class, how hurt it is, what hurts it) with a choice of Off, Any, Folk, Hunters or Few for each, and presets above](docs/screenshots/facts-table.jpg) |  |
| **What each band reveals.** Every fact Size Up can tell, from the band you pick. |  |

## Install

In Foundry's **Add-on Modules** tab, press **Install Module** and paste the manifest link from the latest release. Turn Lorekeeper on in your world and reload.

The first time a GM logs in, **Getting started** asks four short questions: which campaign this is, which journal folders to read, which voice tells creature lore, and whether nameless NPC tokens should become named people. Open it again any time from Settings, Your campaign.

Type `/lorekeeper` to check the install.

## Your first roll

1. Put a creature on a scene and ask a player for a Nature or Arcana check about it.
2. The card opens for you with the lore that roll earned. Edit the text if you like.
3. Whisper it to the player, to everyone who rolled, or to the whole table.

Lore comes in three bands, and you can change each DC:

| Band | Default DC | Who knows it |
| --- | --- | --- |
| Folk | 10 | what anyone has heard |
| Hunters | 15 | what the well-read and the well-travelled know |
| Few | 20 | what only a few know |

A creature with no page of yours is answered by the built-in monster books, which cover the SRD's creatures.

## What's in it

- **Size up** (`/sizeup`, or X over a token): a player reads a creature in or out of a fight, or a person's mood.
- **Ask around** (`/ask <name>`): Investigation or Persuasion about someone the party has only heard of.
- **Dossiers:** one window a face, with what the party knows, how the face feels about them, and your private notes.
- **The Web and the Pinboard:** who is tied to whom, and a board the players can draw on.
- **Factions, clocks and masks:** members stay hooded, and masked faces keep an alias, until the party learns better.
- **Sessions:** a clock, a recap for last time, and a saga page written at the end of the night.
- **Spoiler check** (`/spoilers`): every line a roll could tell, with the risky ones flagged.

[docs/FEATURES.md](docs/FEATURES.md) is the long tour.

## Your own campaign

Lorekeeper reads your journals, and you add profiles as you go. **Save this world as a pack** (Settings, Your campaign) puts a campaign's profiles, factions, names and voice in one file to use in another world.

## What players can see

Your notes, real names behind masks and faces nobody has met are kept in a file only a Gamemaster's screen opens. It has a long random name, but Foundry does not lock files in your world folder, so it is hidden, not encrypted.

## Safety nets

- Tools that change many faces keep a backup first, and so does every update. **Backups and moving** restores one.
- **Is it working?** checks the module in your world on throwaway faces and cleans up afterwards.

## For developers

`game.modules.get("the-lorekeeper").api` has `facesNamedIn(text)` and `revealNext({ key or name, userIds, intro, befell })`.

## Beta, help and license

This is a public beta: back up your world before you install it. Lorekeeper was built with a lot of help from an AI assistant (Claude), code and words both. Report a problem on the repository's Issues page with your Foundry and dnd5e versions and any red lines from the console (F12).

Code under the MIT licence (see LICENSE). Lorekeeper is unofficial Fan Content permitted under the Wizards of the Coast Fan Content Policy. Not approved or endorsed by Wizards. Portions of the materials used are property of Wizards of the Coast. ©Wizards of the Coast LLC.
