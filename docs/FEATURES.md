# Lorekeeper: everything it does

The long tour. The [README](../README.md) is the short one.

A Foundry VTT module for D&D 5e that turns knowledge rolls into campaign lore and keeps track of every NPC your party meets. The module id is `the-lorekeeper`.

A player rolls Arcana, History, Nature or Religion about a creature, person, place or thing. You get a card with the right lore for that roll, taken from your own journals, and one click whispers it to the player. Everything the party learns goes into **The Lore**, a players' journal that writes itself, so nobody has to take notes.

- **Foundry** v13
- **System** dnd5e 5.0 or later (checked on 5.2.5 and 5.3.0)
- **Works with, not required:** midi-qol (fight reads apply their edge automatically) and Angel's Emporium

## What it looks like

These are from a test world, using the example NPC the module can add for you (Maren Holloway, the ferrywoman).

| | |
| --- | --- |
| ![A player's dossier for Maren Holloway: her portrait, Wary toward the party with the GM's reason "You took her ferry across by force", her quote, and a row of pips for each band: Folk and Hunters all known, two Few still to learn](screenshots/player-dossier.jpg) | ![Maren's page in The Lore, the players' journal: her quote, where they met her, her ties, what the folk say and what hunters know](screenshots/the-lore-page.jpg) |
| **A player's dossier.** Only what the party earned, a pip a clue, how much is still hidden, and how the face feels about the party, and why. | **The Lore.** The players' journal writes itself. |
| ![The GM's dossier with Show how it reads: each paragraph of Maren's lore page marked Folk DC 10, Hunters DC 15 or Few DC 20](screenshots/gm-dossier-reads.jpg) | ![The players' Factions board: the Grey Water Smugglers, with one hooded member and the clue the party found](screenshots/player-factions.jpg) |
| **The GM's dossier.** Show how it reads marks the DC of every paragraph. | **Factions.** Members stay hooded until the party learns who they are. |
| ![A player's Web opened on Maren Holloway: Pip on her ring, the words Aunt and nephew in a pill on their tie, and the trail Pip, Maren Holloway in the bar](screenshots/web-ring.jpg) | ![The GM's Settings: During play open, with What players learn first and How the party learns at the top; At setup and Tools below](screenshots/gm-settings.jpg) |
| **The Web, for a player.** It opens on one face with its ties around it, and a trail back. | **Settings.** During play, At setup, and every tool in Tools. |
| ![The GM's card: the tabs and the windows of play in one row, and Learned lately as a feed, each face's picture or initials beside who learned it and its band](screenshots/gm-card.jpg) | ![Try Size Up on Maren: the steps ticked, Roll for Leif and Show all three, and three results side by side: a 6 that learns nothing, an 11 that learns what the folk say, a 21 that reaches what few know](screenshots/try-size-up.jpg) |
| **The GM's card.** Pending rolls, then what the party learned lately. | **Try Size Up.** Maren on your scene, a real roll, or three results side by side; Tidy up puts it all back. |
| ![What each band reveals: a table of facts (how it moves, how protected it looks, its armour class, how hurt it is, what hurts it) with a choice of Off, Any, Folk, Hunters or Few for each, and presets above](screenshots/facts-table.jpg) |  |
| **What each band reveals.** Every fact Size Up can tell, from the band you pick. |  |

## Install

Unzip `the-lorekeeper-v<version>.zip` into your Foundry `Data/modules` folder, or upload it with your host's file manager. Then turn it on in the world and restart the world.

The first time a GM logs in, **Getting started** asks four short questions:
1. Which campaign this is.
2. Where your lore lives: the journal folders to read.
3. Which voice tells creature lore.
4. Whether nameless NPC tokens should become named people.

You can open it again any time from Settings, Your campaign. To check the install, type `/lorekeeper`.

## How lore is earned

Lore comes in three bands, each with its own DC:

| Band | Default DC | Who knows it |
| --- | --- | --- |
| Folk | 10 | what anyone has heard |
| Hunters | 15 | what the well-read and the well-travelled know |
| Few | 20 | what only a few know |

By default a roll earns **clues**: one sentence of a band, plus one more for every 5 points over its DC, up to three per roll. Later rolls build on what the party already knows, and the dossier counts how much is still hidden. If you'd rather hand out a whole band at once, change **Learn by** in Settings.

- **The card.** It opens for you on each roll. It shows what the party already knows, what this roll earns and the text to send, which you can edit. Then whisper it to the roller, to everyone who rolled, or to the whole table.
- **Rulings.** **Write a ruling** gives a subject its own DCs, its own skill and its own text, overriding the journals.
- **Size up** (`/sizeup` or X over a token). A player reads a creature: a knowledge roll out of combat, a fight read in combat, and an Insight read of a person's mood and motives. In a fight, what the read taught (weak to fire, weakest save) stays under the foe on the combat tracker until the fight ends. A fight read that reaches Hunters gives the reader +1d4 on their next attack against that foe, until the end of their next turn; one that reaches Few lets the GM grant advantage instead. Settings, What players learn, **What each band reveals** chooses which facts each band tells (how it moves, how hurt it is, what hurts it, its spells and more), with presets; **What the bands are called** names Folk, Hunters and Few in your campaign's words, with a set of their own for beasts if you like. **Look and feel** sets the whole table's look: Saga hall, Vellum, Lantern or Barovia, an accent, a text size, how portraits sit, and the bands' colours named in your words with what each means; each person's **Your screen** adds their own light or dark, size, spacing, contrast, motion and band shapes. Getting started asks for a look too, with the four shown side by side.
- **Ask around** (`/ask <name>`). Investigation or Persuasion about someone the party has only heard of.

### Where the lore comes from

Lorekeeper reads your adventure's own journals. On a page about a subject:
- the first paragraph is Folk;
- a `# Lore` heading starts Hunters;
- a `# Secrets` heading starts Few.

**Write lore** on any face's dossier gives that face a page of its own in a GM-only journal, **Your lore**. That page is read before any other. **Show how it reads** shows which band each paragraph lands in. **Add the guide** (Settings, Your campaign) writes a journal with a worked example of everything the module reads. **Add the example NPC** beside it puts that example in your world as a real face, Maren Holloway the ferrywoman, so you can try every roll on her, with her nephew Pip, her rival Reeve Halden and the smugglers she works with, so the Web and the Factions board have something to show. **Try Size Up on Maren** puts her on the scene you are viewing and walks you through a real roll, or shows a low, a middle and a high roll side by side; **Tidy up** puts everything back.

For creatures with no page of yours, a monster book speaks:
- **The Wandering Scholar:** a dry, curious scholar who has walked many worlds with a notebook, covering every 5e SRD creature. In any world without a campaign voice of its own he is also the **narrator**: every whisper opens in his words, and each clue says in them how sure it is.
- **The Skald:** a Norse saga-teller.
- **Van Richten:** a Gothic monster hunter.

You can also write a voice of your own in prose, or install one from a file (Settings, The campaign and its voices, Install a voice). A voice file can bring its own narrator too. **Download** the Wandering Scholar to start from his: the file lists his narrator lines first, then his creatures. Change any line, rename the voice, and install it; a world whose monster voice is yours then hears your narrator, with the Scholar for anything you leave out. A narrator line is the slot, a colon and the line, one line per row:

```
voice: Old Mother Grisly

history folk: My gran told it this way, and her gran before her.
arcana few: Hush now, this is not for the market.
nature hunters: I have snared enough of these to know.
insight folk: Look at their hands, child.
any few: Few ever learn this.
unsure: If memory serves,
sure: Mark this:
certain: As sure as winter:
opening: Sit, and I will tell you.
reveal: And there is the face behind the face.
tell: Listen, all of you.

creature: Wolf
common: Wolves hunt in packs and hear you before you see them.
learned: They drag a bitten traveller down; light and fire keep them back.
secret: Kill the leader and the pack scatters.
```

The skills are history, arcana, nature, religion, insight, people and any; the bands are folk, hunters and few. Unsure, sure and certain are the words in front of a clue the roll barely made, made, and beat by far. A slot with several lines picks one each time, and none is heard twice in a session. In JSON, put them under `"narration"`, as `{"history folk": ["..."]}`. The switch **A narrator tells the party what they learn** (What players learn, Size Up) turns every narrator off.

Each whisper opens with a line in the campaign's voice: Norse for Raiders, Gothic in Van Richten's manner for Strahd, plain elsewhere. Each skill has lines for what the folk say, what hunters know and what few know, and no line is heard twice in a session; when you tell the party something yourself, it speaks in the same voice. **Hero lines** (Settings, What players learn) give each hero opening lines from their own past, used on one roll in three; the Raiders and Strahd parties have lines drafted for them.

It shows the whole party on one page, each hero with the player who picked them, a skill at a time, with a box for Folk, Hunters and Few; Export saves the party's lines as a text file and Import reads one back, or pasted text, by hero name. Windows are sized alike: a number setting takes a short box so its words read across the row, the Ties lines run full width under each pair, and every Portrait gallery card stands the same height.

Every window and dialog scrolls when it is shorter than what is in it, on a small screen or made smaller by hand. A face's page keeps its top quiet: face and name in one row with the lore tools as small icons, two lines under the name on the narrow page for how they seem and stand, and the writing tools as one row of links. Under 560 wide a page is the narrow page, dragged there or docked; the profile check lists what is missing and A little life starts folded.

A face's page wears the Saga look: a gold name, carved section titles, gold diamonds on every fold and tabs as an underlined index. A Size Up raises a carved rune ring round the token, seen by the reader and the GM: fire runs a third, two thirds or all the way round by how deep the read went, and a read that earned nothing gets a grey spark. In a Curse of Strahd world it is a blood ring instead, and the clocks' animations run blood red.

The rings last about three seconds, and a face's lore runs at full length. Nine moments mark the table's turns: a mask falling, a mystery's name, a clue's pips, a read inking in, What we know ticking up, a hunch stamped, and titles for a full clock, a reveal and a session's end; each viewer can turn them off. Every window wears the Saga look.

The read slip keeps its dark titles, being parchment in every theme. In a Curse of Strahd world the windows take on Crimson night, blood-red titles on plum-black. A face with no Tells or Heart reads from its stat block: its name, gear, spells, scores, skills and alignment shape what Insight notices.

Insight also sees how a person is right now: hurt, poisoned, afraid or worn out.


Every window moves a little: it rises into place, the rail's marker glides, lists settle in and folds open smoothly; the Web's threads draw themselves and a face you point at lights its ties; new lines and new faces show themselves once; counts roll over. Calm motion stops all of it. The Web's key sits behind a Key button, What happened reads on one column, Session is grouped by when you use it, and the gallery puts new faces first.

A Size Up in a fight opens with how the foe is holding up: a hint for Folk, the meaning for Hunters and Few, nothing on a miss. Bone, stone and slime crack rather than bleed, a second look says how it stands now, and What each band reveals can raise it or turn it off.

The first time the party meets someone, a ring closes round their token and a mark lands on it, a rune in Raiders or a wax seal in Strahd, with the name the party knows them by.

A player can read the room with one Insight roll over everyone in sight, told as a short paragraph and kept nowhere.

A first Insight read says what anyone would notice, from a new line for every book face in Example Campaigns, with nothing to paste.
Each Insight roll tells something the one before did not: new Tells and Heart for every book face, which old pages pick up with nothing to paste, and four new checks in Write Tells and Heart.
Is it true? gives a tell from the stat block (a guard answers like a report), a face with its own lines gets one small thing from its sheet on a first read, and about 170 more stat block details.
Anyone with no Tells or Heart of their own, a rolled persona, your own face or a plain Guard, is read to the same rules as the book faces, never from a persona's secret, and the read takes in what is true right now: wounds, mood, the hour, who they know nearby, a crowd, how they feel about you.
People remember what the party did: mark a bribe, a threat, a kindness, a wrong, a life spared or a lie caught beside a token's mood, and every read of them shows it; Read the room tells who keeps glancing at whom and what hangs over the room; a fight read tells a person's nerve; and reads notice a body nearby and the weather.
The lines those reads are built from are about three times as many, so they repeat far less.
A plain token is read by what it is: sixteen callings (guard, bandit, cultist, priest, noble, merchant, smith, innkeeper, sailor, hunter, bard, scholar, healer, mage, spy, commoner) each have their own giveaways, doings, night lines and what folk say of their kind.
The session clock counts a connected player who owns a character sheet, not only one with a character picked in User Configuration, and Not a session no longer holds past the night.
Size Up notes in the combat tracker wrap and grow, so nothing is cut off; a slider sets how many people may size up in one fight; and only named NPCs with hidden names meet the party as strangers, with a switch to turn that off.
A Size Up tells what it sees of a creature in the campaign's voice and by the kind of creature it is, woven into a few vivid sentences instead of one plain line a fact.
A Size Up now says more: how sure your character is, an opening line for every creature in the three monster books, its size, its kin beside it or fallen, a breath weapon, regeneration, pack tactics or magic resistance told as what they do, the weather and the dark, a sage's voice for Vecna, and twice the lines.

A Size Up opens once, never with two lines that say the same, and a creature's opening line is held to its sheet. A rolled persona on a Cultist or Spy token is known to the world by a cover job and reads as she or he by name. **Token art** (Settings, Persona names) takes a folder of your own with a folder per role (Bandit, Raider), each with female and male: a placed stock token becomes a woman or a man, half and half, named and pictured from that side; **Make role folders** makes the empty folders for the stock statblocks of the world and its compendiums (the SRD among them), a group at a time; a name you type on the token picks its side too. The Session tab names anyone the session clock is not counting.
Health moves a Size Up: a fresh creature is harder to read and a hurt one easier, and the card says why.

Steadier and calmer: one GM answers when two are on, a player's words wait for a GM still loading, a Size Up's Success on the roll matches what it teaches, Seen keeps only what was told, hidden tokens stay hidden, windows fold as they close, and long campaigns keep What befell and the Deeds to a size.

People read more by what they are: thirty callings (a captain, knight, gladiator, pirate, mercenary, thug, acolyte, druid, servant, thief, assassin and gravedigger among them) each have their own looks, habits, giveaways and what folk say, a read opens in many more ways, and `node tools/check-reads.mjs` names any two SRD people who still read alike.

Size Up takes a bonus action in a fight: the sheet feature costs a Bonus Action (midi-qol spends it, as it does for Chris's Premades), a second Size Up in the same round asks first, the combat tracker shows each character's Size Ups, and Give Size Up offers to change feats already given.

Size Up has a second use, an action (1.27.0). It asks Social (Insight: mood, what they want, how they feel about you, whether they lie) or Combat (weak spots, weakest save, how they fight), in a fight or out, and tells the whole read; in a fight every DC is 2 lower. NPCs can carry it too: Give Size Up puts the feature in the Items sidebar, so you can drag it onto any sheet, then target a hero and use it from the NPC. Only GMs see an NPC's read: at Secret it gets advantage on its next attack against that hero, and a miss leaves it Misjudged, at disadvantage on its next check, attack or save. A hero who rolls a natural 1 is Misjudged against the creature they read: disadvantage on their next check, attack or save against it, gone once used or after a minute.

Folk named for their kind (a goblin, an orc, a drow, a merfolk and eleven more) read as their kind, a job in the name still speaking first, and two people never get the same line in one session.

Chapter Plates, a new look: every window is solid in a cover colour (sea blue, or blood red in a Strahd world), a face's page opens on a coloured plate with the portrait in an arch and is read on paper, its tabs keep to one row with the rest under More, titles are set in engraved capitals, and a face with no picture gets its initial in an arch.

A fighter's Size Up saved by Tactical Mind (a Second Wind use spent) does not count toward their Size Ups for the fight.

Settings sit under plain headings you can fold, each with a count: Size Up's limits, bonus action, health, voice and band facts together under one; the search finds a heading by its name.

Ink moments: a tie newly told spreads across the Web as wet ink and a small knot seal lands on it; an answered question gets the same seal on the board; the session clock's pill holds a small hourglass of ink that empties as the session goes, one drop falling as each minute turns; and Inspiration given on Second Throw's card gets a gold Inspired seal by the name. Each plays once, and Calm motion shows them still.

Reads take in more of the stat block (Wisdom, every skill, tongues, danger, features), show what ails someone, go deeper on a second look, are better for a reader of the same calling or kind (+2 and one more thing), and mislead on a miss by 5 or more; Read the room names who leads and reads the people you target.

## Faces

Every NPC the party meets becomes a **face**: when you speak as its token, when it joins a fight with the players, or when you press Met.

- **The Dramatis Personae** is a GM-only journal with a profile page for each face. It covers what they feel, what they want, how they fight, and what they would count as winning or losing. Write profiles yourself, paste a whole document of them into **Read profiles from text**, or let **Draft lore from profiles** draft lore for each face's empty bands, for you to tick and change.
- **The dossier** docks beside an NPC's sheet and shows the profile, the ledger of meetings and the face's ties. Players get their own dossier, holding only what they have learned.
- **Masks** let a face go by an alias until you **Reveal** them. **Mask** asks what the players call them, with suggestions; a face masked by itself goes by "Stranger A", and a reveal adds the real name to the old lines that named the alias. A face is masked when its token hides its name (any nameplate setting but Hover by Anyone and Always for Everyone), or when you press Mask. Its tokens then wear the alias too, so the combat tracker and chat cards never say the real name, and get it back on the reveal. Faces masked by an older Lorekeeper keep long names like "the stranger at Foundry Virtual Tabletop (5)"; **Tidy old aliases** (in Is it working?, which says when any are left) switches them to letters, with their tokens, pages and lines.
- **Fame and home ground.** A famous face is easier to know. Rolling about someone on their own ground gets +2.
**The Web** maps the faces and the ties between them, and you choose which threads the players see. A player's Web opens on one face with its ties around it and a trail back; **Whole web** shows everyone, with strangers folded into one bubble per place.

**New since last session** makes what the party learned since then glow, and a tie under the pointer says its words. **Ties and factions** suggests ties from the profiles. Each tie has one editor, its card: drag from a face's + to another, type a name in **Tie to…**, or press Edit on any tie in the list or the Ties window.

**As players see it** shows the GM the Web exactly as the party sees it, and the Ties window shows the line the table will read before you tell them. The Web's **View** can arrange it **By chapter**, a column for each chapter in story order (players see where they met each face instead), and players can arrange theirs by the factions they know. The **Pinboard** shows each face as an index card in rows by place;

**Board look** (the GM's) picks its board and card paper or your own images for them, and everyone can draw on it with the tool belt: a pen, circles, arrows and sticky notes, each mark kept beside its card. Pull **red string** between two cards to say what you suspect; **Threads** lists every string and the GM makes one a tie or says it is not so.

**Replay** shows what the party knew session by session, faces met later greyed and that night's new ones lit, and **By faction** gives each faction its row. Press a card for its story: what the party learned of it, and when. A sticky note can **ask the GM** whether it is right, answered with a stamp.

**Board look** offers eight ready-made boards (Longhouse and Barovia among them) or your own, made piece by piece and shared as a file. Each faction's **Story** shows its card beside what the party learned of it, session by session. Players get an **Answers** tab with the GM's word on everything they asked.

A **Tonight** strip on the Pinboard counts the session's changes, and **Our guesses** puts the party's open strings on the Web. End the session adds an **At the board that night** paragraph to the saga, posts the night's card to the table and adds it to **The board's nights** page; a face's dossier shows the party's guesses about it, with a **Guesses** tab where the GM judges them. A player's first Pinboard opens with two **practice cards** to try each tool on, a session that starts posts **Last time at the board** to everyone, and an **asking tray** over the scene lets the GM answer a note that asks without opening the board.

The Sessions window can post Last time at the board by hand, and a player's practice keeps its ticks. A GM's first Pinboard brings a practice ask from a pretend player into the asking tray and their string into Threads, to answer and judge before the table does; nothing is saved. Reads answer the moment: opening lines speak in the campaign's voice (Norse, Gothic or Plain), each clue is said as sure as the roll was and in the skill's words, a clue that bears on a string on the Pinboard comes first, Insight hands the mood you set on a token and lets you tap whether what a person just said is true, a read with nothing new says how the face stands right now, and each character may size up twice a fight.

Named people speak in a voice of their own: talk about a person, told by the place or faction the reader knows them by; an Insight read out of a fight gives what they want from the party (set beside the mood) and how they stand toward the party, and turns their lore as well. A profile's Tells section, what a sharp eye or a little asking around picks up about them, is what that middle roll of Insight tells, so a face's hidden wants stay the GM's. A profile's Heart, the feeling under it all and the small tell that gives it away, is what a top Insight roll reads; the hidden fact in its Only line stays for lore rolls.

A person with no profile gets aspects, a look, a smell, a habit, a small love and a worry rolled from tables in the campaign's voice, so an Insight read still finds something; a role in braces, {the baker}, names the town's real face; you keep or change them from a card, the dossier, or the tables in Settings. **Write Tells and Heart** on a dossier drafts both from what the page already says, in the campaign's voice and never from its secret, checks every line as you type (two sentences, a tell you can see, no secret, no word the campaign never uses), and **Copy for Claude** hands Claude the rules, the page and the campaign's voice to write better ones; **Since last time** offers new Tells when something befalls a face or the party learns their secret, and **Step back** undoes;

**Campaign voice**, in Settings, says the setting, its words and what stays secret. **Profiles with your AI**, in Settings and in Fill in the gaps, shows the profile formula section by section and saves it as a file for any AI (ChatGPT, Claude, Gemini or your own), with the campaign voice, a worked example and the names of the faces still missing a profile; paste the answer into Read profiles from text, code fence and all. With the Example Campaigns 1.4.0, every named person of the three books has lore of their own, so a knowledge roll on one with no page still finds the folk, learned and few bands in the book's voice;

Is it true? shows each person's own giveaway, from their Heart, when they lie or hide something; Copy for Claude is Copy for your AI. Read profiles from text writes each profile onto the face already there (never an Extra copy, a masked face under its mask), folds a pasted person found twice or in forms, and finds stat blocks by looser names.

**Check first** shows what a paste will do before anything is written: who joins an actor, who gets a new one, who is folded, and each stat block not found, with a box to name another. A paste lands on the face you already have by name or alias first, and matches actors by alias, token name or form. The writer and Campaign voice write in the module's font with boxes that fit their words, and Read profiles from text opens with one line.

Show how it reads tags each lore line your page, the page or the book, shows the book's lines in the bands your pages leave empty, and Make it mine copies a book band onto the face's own page in the writer. A rolled persona has lore of their own on knowledge rolls, made up from their profile and the same every time; their dossier shows it with Roll again and Keep, and Make a character opens a card with their profile and drafted lore page, written together. Colours has a tab for each place, Windows, Journal pages and Chat, so the journal's colours never reach chat; chat text is Foundry's own and its accents are fitted to the chat behind them.

An Insight read is kept on the person: the dossier's Lore shows what is said of them beside what was read in them (Emotions, Tells and Heart, who read each and when), and a face with no talk of it promises none. A private Insight read is its reader's and can be shared with the party; the GM can take a read back from What the players know; Ask around knows what the campaign book says of its people; and if Lorekeeper: Example Campaigns is off or too old, the GM is told at login and in Is it working?.

In a dossier the parts under the face each fold, their words first, with a glance while shut, and a narrow dossier shows the profile tabs before them. The card's **Session** tab holds everything about a session: tonight as the clock sees it, Post Previously, Rolls of the Night, End the session, Read my notes, the past sessions and the clock's settings; a session starts by itself at four players, a number you set there. Players have a row of things to try (Ask around, Size up here, Size up an item, My backstory) and a What happened tab; the Pinboard and the Questions board are named apart, the scene's window is Scene at a glance, Ties is on the rail, and /card opens the card.

A player's Call it out made with no GM on reaches the GM as soon as their screen has loaded. Ten tools for the table: Secrets for tonight that tick themselves, Write the prep, Draw rumours, In a hurry on a dossier, Hunches, the players' Case file, Copy the letter, faction clocks, lore pins on the map, and Research in downtime. Rumours read as whole thoughts with a false one every time, In a hurry says how a person seems, the Case file folds quiet faces into one line, and midi-qol attacks count as attacks.

**Spoiler check** (Settings, What players learn, or /spoilers) shows every line a roll could tell of each face, DC by DC, and flags the ones that may give a secret away: an Insight read falling back on Motivations or an Only sentence for want of Tells or a Heart, words that say a hidden truth, the adventure talking to its GM, statblock text, someone the party has not met, and lore read from a page not about them; Keep from players, Write Tells and Heart, a page of their own, or It's fine. **Add the guide** makes two journals: the GM's, with a page on how to use every window, and **Lorekeeper: for players**, which players open themselves;

Ask around, rumours, research and the letter leave out what the Spoiler check flags, and a first meeting that could spoil sends the GM a note. The session clock shows as a pill above chat with pause, a break note, a warning and a session length; faction clocks are pies in the faction's colour, up to 12 slices, several a faction, told when they fill, moving by themselves and chaining to a next clock; every window has a **?** with a guided tour and its guide page. One session number everywhere, set once on the Session tab; step buttons on faction clocks; the ? menu floats.

- **Timeline, Deeds and the saga.** Timeline holds what befell each face. Deeds tracks the party's kills, with a menu to strike or move one. At a chapter's end, a saga page tells the story so far. Deeds also counts **Gifts**: Inspiration a hero spent so another could throw again, through Second Throw, and the saga tells whose roll it saved. A gift the GM returns on Second Throw's card is struck, counted for no one.

### Making your own Pinboard board

Board look, **Make your own**, builds a board from five pieces. Each piece has a standard so cards stay easy to read:

- **Board**: a webp or jpg under 1 MB, 1920 by 1080 to fill the board, or a square of 512 that repeats like tiles. Keep it dark or dim so the cards stand out.
- **Card paper**: about 340 by 176, light enough for dark writing, plain in the middle where the name goes.
- **Pins**: a small png with a clear background, about 64 by 64, or a colour.
- **String**: a colour. Red reads as a guess on most boards.
- **Handwriting**: any font your world has loaded. Foundry's Core Settings can add more.

The preview tells you when cards may be hard to read on your board. **Save as a file to share** writes the board to one small file. Its images stay on your server, so send the image folder with the file; the other GM uploads it to the same place before using **Import a board file**.

## What players see

A player's toolbar has one **Lorekeeper** button. It opens their home: **People** (every face the party met, with a pip for each clue), **The Web**, **Factions** and **Our notes** (the party's notes and theories). A face with something new since the last session carries a gold dot and says how much. A face's standing toward the party shows beside its name, and its dossier says why.

Players see only what the party has earned: the bands and clues they rolled for in The Lore, the faces they met, their dossiers, the threads you revealed on the Web, and their own notes. The Dramatis Personae, your profiles, your notes, Who knows and the self-check stay behind the screen. `/lore` shows each user the commands that are theirs.

| Command | Who | Does |
| --- | --- | --- |
| `/lore` | everyone | the command card |
| `/sizeup`, X | everyone | size up the hovered or targeted creature |
| `/ask <name>` | everyone | ask around about someone |
| `/dossier`, I | everyone | the dossier of a face |
| `/faces`, `/timeline`, `/sessions`, `/web`, `/board` | everyone | the gallery, what befell, the session log, the Web, the mystery board |
| `/question`, `/backstory` | everyone | pin a question; bring in your character's past |
| `/lorekeeper` | GM | the self-check |
| `/recap`, `/sessionend` | GM | post Previously; close a session in one press |
| `/whoknows`, `/night`, `/ties`, `/notes` | GM | who knows what; tonight's faces; ties for every face; read your session notes |
| `/rehearse` | GM | play the module through on throwaway things |

## Your own campaign

Lorekeeper works with any campaign: it reads your journals, and you add profiles as you go. **Save this world as a pack** (Settings, Your campaign) puts a campaign's profiles, factions, persona names and voice in one file, ready to install in another world.

## Sessions

With the session clock on, a session starts on its own once enough players are here, and pauses (saying who is missing and when it ends) if they leave. At the start the GM gets a notice with **Post Previously**; at the end, **The session, wrapped** shows who was met and learned, and what to do before next time. A clue whispered to a player now shows the face, its band and its pips. On a roll's card, the views are labelled buttons and the chosen roll shows its total large, with **Whisper to** beside it.

Other modules can teach lore too: `game.modules.get("the-lorekeeper").api` has `facesNamedIn(text)` (the faces a text names, first named first) and `revealNext({ key or name, userIds, intro, befell })` (the next band on a face to those players, on the active GM's client). The Raiders Suite uses it for its dreams and Downtime studies, and holds those settings itself. Raiders Campaign Journals (1.3.0 or later) offers `api.recap(since, until)`; the GM's wrap-up lists those lines, and the players' saga never does.

Two moments of the night move (1.23.0): Begin tonight unrolls like a scroll, and a saga just written bleeds in under a wax seal. A GM can play either again, changing nothing in the world, with `game.modules.get("the-lorekeeper").api.motion.demo("begin")` or `api.motion.demo("saga")` (the saga one takes `{ text, n }` for your own words and seal number). Less motion, under Your screen, turns both off.

## Tools

Settings, **Tools** holds every one-off tool:
- **Catch up**: who the party met before Lorekeeper kept count, from the chat log, your books and the chapters played, in one list to tick; your session notes a button away.
- **Fill in the gaps**: profiles from the book or pasted, then lore drafted from them, then the faces a roll would still hand nothing.
- **Ties**: confirm what the profiles suggest, choose which ties the party learns, and the words they read.
- **Is it working?** and **Backups and moving**, below.

## Safety nets

- Every tool that changes many faces at once keeps a backup first. **Backups and moving** lists them, with a Restore each.
- Every update keeps a backup too: the first time a new version loads in a world, your notes are saved before anything else runs. A private card in chat then asks for the guide, which session this is and the tour, with **Put them back** for that backup.
- **Is it working?** shows the self-check, and **Run them all** checks the module in your world using throwaway faces. It cleans up afterwards. On a light or parchment chat card, Lorekeeper's whisper headings and the self-check's lines are dark enough to read easily.

- Changes are listed under **What's new**, each with a Show me.

## Credits

Code under the MIT licence (see LICENSE). The campaign names above belong to their publishers. This is unofficial fan content, not approved or endorsed by them.

What changed in each version is in CHANGELOG.md, and inside the module under What's new.
